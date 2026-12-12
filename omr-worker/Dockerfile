FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    desktop-file-utils \
    fontconfig \
    hicolor-icon-theme \
    libfreetype6 \
    libgtk-3-0t64 \
    libxi6 \
    libxext6 \
    libxrender1 \
    libxtst6 \
    python3 \
    python3-pip \
    python3-venv \
    shared-mime-info \
    tesseract-ocr \
    tesseract-ocr-deu \
    tesseract-ocr-eng \
    tesseract-ocr-fin \
    tesseract-ocr-lat \
    tesseract-ocr-swe \
    && rm -rf /var/lib/apt/lists/* \
    && if [ ! -e /usr/lib/x86_64-linux-gnu/libgtk-3.so ] && [ -e /usr/lib/x86_64-linux-gnu/libgtk-3.so.0 ]; then \
         ln -s /usr/lib/x86_64-linux-gnu/libgtk-3.so.0 /usr/lib/x86_64-linux-gnu/libgtk-3.so; \
       fi

# Replace Ubuntu's LSTM-only tessdata with full Legacy+LSTM tessdata required by Audiveris TesseractOrder
RUN set -eu; mkdir -p "$TESSDATA_PREFIX"; for lang in eng fin swe fra deu ita spa; do \
      curl -fsSL --retry 3 "https://raw.githubusercontent.com/tesseract-ocr/tessdata/main/$lang.traineddata" -o "$TESSDATA_PREFIX/$lang.traineddata"; \
    done

ARG AUDIVERIS_VERSION=5.11.0
RUN mkdir -p /usr/share/desktop-directories /usr/share/applications /usr/share/mime/packages /usr/share/icons/hicolor \
    && curl -fL "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb" -o /tmp/audiveris.deb \
    && apt-get update \
    && apt-get install -y --no-install-recommends /tmp/audiveris.deb \
    && rm -f /tmp/audiveris.deb \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/omr-venv \
    && /opt/omr-venv/bin/pip install --no-cache-dir \
       pymupdf==1.25.5 \
       pillow==11.1.0 \
       numpy==2.2.4

ENV PATH="/opt/omr-venv/bin:/opt/audiveris/bin:${PATH}"

WORKDIR /opt/omr
COPY preprocess_and_omr.py /opt/omr/preprocess_and_omr.py

# Verify Audiveris CLI starts cleanly in headless container
RUN /opt/audiveris/bin/Audiveris -help

WORKDIR /work
