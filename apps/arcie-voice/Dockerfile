# Arcie's voice: Piper over HTTP, on the CPU, inside the compose network only.
#
# Licences: the Piper engine (piper-tts, OHF-Voice/piper1-gpl) is GPL-3.0 and is
# run here unmodified as its own process; nothing of ours links to it. The voice
# en_US-norman-medium is trained on LibriVox recordings, public domain per its
# model card. Check the card of any other voice before using it: several Piper
# voices do not allow commercial use.
FROM python:3.12-slim

RUN pip install --no-cache-dir 'piper-tts[http]'

ARG ARCIE_VOICE=en_US-norman-medium
ENV ARCIE_VOICE=${ARCIE_VOICE}
# The package's module has been named both piper and piper_tts.
RUN MODULE=$(python -c "import importlib.util as u; print('piper_tts' if u.find_spec('piper_tts') else 'piper')") \
    && echo "$MODULE" > /etc/piper-module \
    && mkdir -p /voices && cd /voices \
    && python -m "$MODULE.download_voices" "$ARCIE_VOICE" \
    && test -f "/voices/$ARCIE_VOICE.onnx" \
    && useradd --system piper

USER piper
EXPOSE 5000
CMD ["sh", "-c", "exec python -m \"$(cat /etc/piper-module).http_server\" --host 0.0.0.0 --port 5000 --data-dir /voices -m \"$ARCIE_VOICE\""]
